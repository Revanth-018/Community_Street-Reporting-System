import { Check, Copy, Download, FileCode2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { fetchFlaskFileContent, fetchFlaskFiles } from '../lib/api.ts';

export function FlaskSourceView() {
  const [files, setFiles] = useState<{ path: string; size: number }[]>([]);
  const [selected, setSelected] = useState<string>('');
  const [content, setContent] = useState<string>('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    fetchFlaskFiles()
      .then((res) => {
        setFiles(res.files);
        if (res.files.length > 0) {
          const readme = res.files.find((f) => f.path === 'README.md') ?? res.files[0];
          setSelected(readme.path);
        }
      })
      .catch(() => setFiles([]));
  }, []);

  useEffect(() => {
    if (!selected) return;
    fetchFlaskFileContent(selected)
      .then((res) => setContent(res.content))
      .catch(() => setContent('Unable to load file contents.'));
  }, [selected]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(content);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // clipboard unavailable
    }
  };

  const handleDownload = () => {
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = selected.split('/').pop() || 'file.txt';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">
          Python Flask + SQLite project package
        </h1>
        <p className="text-sm text-slate-600 mt-1 max-w-2xl">
          Complete standalone source files saved in <span className="font-mono text-slate-800">flask_app/</span> matching the exact requested stack (Python Flask, SQLite, HTML, CSS, JavaScript, and Bootstrap 5) with setup and run instructions.
        </p>
      </div>

      <div className="grid lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 text-xs font-semibold text-slate-700 bg-slate-50">
            flask_app/ files ({files.length})
          </div>
          <ul className="divide-y divide-slate-100 max-h-[520px] overflow-y-auto">
            {files.map((f) => (
              <li key={f.path}>
                <button
                  type="button"
                  onClick={() => setSelected(f.path)}
                  className={`w-full px-4 py-2.5 text-left flex items-center justify-between gap-2 text-xs transition-colors cursor-pointer ${
                    selected === f.path
                      ? 'bg-blue-50 text-blue-800 font-medium'
                      : 'text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <span className="inline-flex items-center gap-2 min-w-0 truncate">
                    <FileCode2 className="w-3.5 h-3.5 shrink-0" />
                    <span className="font-mono truncate">{f.path}</span>
                  </span>
                  <span className="font-mono tabular-nums text-[11px] text-slate-400 shrink-0">
                    {Math.max(1, Math.round(f.size / 1024))} KB
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>

        <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-3 border-b border-slate-200 flex items-center justify-between gap-3 bg-slate-50">
            <span className="font-mono text-xs font-medium text-slate-800 truncate">
              flask_app/{selected}
            </span>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'Copied' : 'Copy'}
              </button>
              <button
                type="button"
                onClick={handleDownload}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Download
              </button>
            </div>
          </div>
          <pre className="p-5 text-xs font-mono leading-relaxed text-slate-800 bg-white overflow-x-auto max-h-[520px]">
            {content}
          </pre>
        </div>
      </div>
    </div>
  );
}
