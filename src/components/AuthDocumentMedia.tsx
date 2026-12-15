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
  className?: string;
}> = ({docId, title, className}) => {
  const {token} = useAuth();
  const [srcUrl, setSrcUrl] = useState<string>('');
  const [error, setError] = useState('');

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

  if (error) {
    return (
      <div className="p-6 text-center text-xs text-[var(--cc-danger)]">
        {error}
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

  return <iframe title={title} src={srcUrl} className={className} />;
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
