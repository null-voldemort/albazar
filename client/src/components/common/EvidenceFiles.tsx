import React, {useState} from 'react';
import {Download, FileText, LoaderCircle, Paperclip, ShieldCheck, UploadCloud} from 'lucide-react';
import {apiFetch} from '../../lib/api';

export interface EvidenceFileItem {
  id: number;
  original_filename: string;
  content_type: string;
  size_bytes: number;
  created_at: string;
  expires_at: string;
  uploader_type?: string;
}

interface EvidenceFilesProps {
  files?: EvidenceFileItem[];
  enabled: boolean;
  uploadUrl?: string;
  downloadBase: string;
  onUploaded?: () => void | Promise<void>;
  title?: string;
}

function formatBytes(value: number): string {
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(0)} KB`;
  return `${(value / (1024 * 1024)).toFixed(1)} MB`;
}

export function EvidenceFiles({files = [], enabled, uploadUrl, downloadBase, onUploaded, title = 'Supporting evidence'}: EvidenceFilesProps) {
  const [busy, setBusy] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [error, setError] = useState('');

  const upload = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selectedFile || !uploadUrl || busy) return;
    const form = event.currentTarget;
    setBusy(true);
    setError('');
    try {
      const body = new FormData();
      body.append('file', selectedFile);
      await apiFetch(uploadUrl, {method: 'POST', body});
      setSelectedFile(null);
      const input = form.querySelector('input[type="file"]') as HTMLInputElement | null;
      if (input) input.value = '';
      await onUploaded?.();
    } catch (uploadError: any) {
      setError(uploadError?.message || 'Evidence upload failed.');
    } finally { setBusy(false); }
  };

  return (
    <section className="rounded-btn border border-border bg-surface/50 p-3 space-y-3">
      <div className="flex items-center gap-2">
        <Paperclip className="w-3.5 h-3.5 text-primary"/>
        <h4 className="text-xs font-semibold text-heading">{title}</h4>
        <span className="text-[10px] text-muted">{files.length}/8</span>
      </div>
      {files.length > 0 ? <div className="space-y-2">{files.map((file) => <div key={file.id} className="flex items-center justify-between gap-3 text-xs"><div className="flex min-w-0 items-center gap-2"><FileText className="w-4 h-4 shrink-0 text-muted"/><div className="min-w-0"><p className="truncate text-heading">{file.original_filename}</p><p className="text-[10px] text-muted">{formatBytes(file.size_bytes)} · {file.uploader_type || 'case participant'} · {new Date(file.created_at).toLocaleDateString()}</p></div></div><a href={`${downloadBase}/${file.id}`} className="inline-flex shrink-0 items-center gap-1 rounded px-2 py-1 text-primary hover:bg-primary-soft" aria-label={`Download ${file.original_filename}`}><Download className="h-3.5 w-3.5"/><span className="hidden sm:inline">Download</span></a></div>)}</div> : <p className="text-[11px] text-muted">No evidence files have been attached.</p>}
      {uploadUrl && enabled ? <form onSubmit={upload} className="flex flex-wrap items-center gap-2 border-t border-border pt-3"><input type="file" accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp" onChange={(event) => {setSelectedFile(event.target.files?.[0] || null);setError('');}} className="min-w-0 flex-1 text-[11px] text-muted file:mr-2 file:rounded file:border-0 file:bg-bg file:px-2 file:py-1.5 file:text-[11px] file:font-semibold file:text-heading"/><button type="submit" disabled={!selectedFile || busy || files.length >= 8} className="inline-flex items-center gap-1 rounded-btn bg-primary px-3 py-2 text-[11px] font-semibold text-primary-contrast disabled:opacity-50">{busy ? <LoaderCircle className="h-3.5 w-3.5 animate-spin"/> : <UploadCloud className="h-3.5 w-3.5"/>}{busy ? 'Scanning…' : 'Upload'}</button><p className="w-full flex items-center gap-1 text-[10px] text-muted"><ShieldCheck className="h-3 w-3"/>PDF/JPEG/PNG/WebP · 10MB max · malware scan required · private to this case</p>{error && <p role="alert" className="w-full text-[11px] text-rose-600">{error}</p>}</form> : uploadUrl ? <p className="border-t border-border pt-2 text-[10px] text-muted">File attachments are temporarily unavailable. The server must enable private evidence storage and configure malware scanning.</p> : null}
    </section>
  );
}
