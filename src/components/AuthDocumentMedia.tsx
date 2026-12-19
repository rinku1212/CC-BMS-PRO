import React, {useEffect, useState} from 'react';
import {
  downloadAuthorizedDocument,
  fetchAuthorizedDocumentBlob,
  registerObjectUrl,
  revokeObjectUrl,
  useAuth,
} from '../lib/auth';

export const AuthImage: React.FC<{
  docId: string;
  alt: string;
  className?: string;
}> = ({docId, alt, className}) => {
  const {token} = useAuth();
  const [srcUrl, setSrcUrl] = useState<string>('');
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let createdUrl = '';
    setFailed(false);

    if (!token || !docId) {
      setSrcUrl('');
      return;
    }

    fetchAuthorizedDocumentBlob(docId, false)
      .then((blob) => {
        if (cancelled) return;
        createdUrl = registerObjectUrl(URL.createObjectURL(blob));
        setSrcUrl(createdUrl);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });

    return () => {
      cancelled = true;
      if (createdUrl) revokeObjectUrl(createdUrl);
    };
  }, [docId, token]);

  if (failed) {
    return (
      <div
        className={`${className || ''} flex items-center justify-center bg-[var(--cc-surface-2)] text-[10px] text-[var(--cc-text-muted)]`}
      >
        Unavailable
      </div>
    );
  }

  if (!srcUrl) {
    return <div className={`${className || ''} bg-[var(--cc-surface-2)] animate-pulse`} />;
  }

  return <img src={srcUrl} alt={alt} className={className} />;
};

export const AuthIframe: React.FC<{
  docId: string;
  title: string;
  fileName?: string;
  className?: string;
}> = ({docId, title, fileName, className}) => {
  const {token} = useAuth();
  const [srcUrl, setSrcUrl] = useState<string>('');
  const [error, setError] = useState('');
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let createdUrl = '';
    setError('');

    if (!token || !docId) {
      setSrcUrl('');
      return;
    }

    fetchAuthorizedDocumentBlob(docId, false)
      .then((blob) => {
        if (cancelled) return;
        createdUrl = registerObjectUrl(URL.createObjectURL(blob));
        setSrcUrl(createdUrl);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Unable to preview document.');
        }
      });

    return () => {
      cancelled = true;
      if (createdUrl) revokeObjectUrl(createdUrl);
    };
  }, [docId, token]);

  async function handleFallbackDownload() {
    if (downloading) return;
    setDownloading(true);
    try {
      await downloadAuthorizedDocument(docId, fileName || title || 'document.pdf');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to download document.');
    } finally {
      setDownloading(false);
    }
  }

  if (error) {
    return (
      <div className="p-6 text-center text-xs text-[var(--cc-danger)] space-y-2">
        <p>{error}</p>
        <button
          type="button"
          onClick={handleFallbackDownload}
          className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--cc-border)] bg-[var(--cc-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--cc-text)] min-h-[38px]"
        >
          Download / Open File
        </button>
      </div>
    );
  }

  if (!srcUrl) {
    return (
      <div className="p-6 text-center text-xs text-[var(--cc-text-muted)]">
        Loading document preview...
      </div>
    );
  }

  return (
    <div className="w-full flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--cc-border)] bg-[var(--cc-surface)] px-3 py-2 text-xs">
        <span className="text-[var(--cc-text-2)]">
          If your phone WebView shows a blank PDF frame, tap to open or save externally:
        </span>
        <button
          type="button"
          disabled={downloading}
          onClick={handleFallbackDownload}
          className="rounded-lg cc-grad-blue px-3 py-1.5 font-semibold text-white whitespace-nowrap min-h-[36px] disabled:opacity-60"
        >
          {downloading ? 'Preparing...' : 'Download / Open PDF'}
        </button>
      </div>
      <iframe title={title} src={srcUrl} className={className} />
    </div>
  );
};

export const AuthDownloadButton: React.FC<{
  docId: string;
  fileName: string;
  className?: string;
  children: React.ReactNode;
}> = ({docId, fileName, className, children}) => {
  const [busy, setBusy] = useState(false);

  async function handleClick() {
    if (busy) return;
    setBusy(true);
    try {
      await downloadAuthorizedDocument(docId, fileName);
    } finally {
      setBusy(false);
    }
  }

  return (
    <button
      type="button"
      disabled={busy}
      onClick={handleClick}
      className={className}
    >
      {children}
    </button>
  );
};
