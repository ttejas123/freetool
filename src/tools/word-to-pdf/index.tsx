'use client';

import { useState, useRef, useEffect } from 'react';
import { useFilePaste } from '@/hooks/useFilePaste';
import { FileDown, Upload, FileText, Loader2, CheckCircle2 } from 'lucide-react';
import { SEOHelmet } from '@/components/SEOHelmet';
import { Workspace, StepPanel } from '@/components/tools/Workspace';
import { cn } from '@/lib/utils';

export default function WordToPdf() {
  const [file, setFile] = useState<File | null>(null);
  const [isConverting, setIsConverting] = useState(false);
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const validateAndSetFile = (selected: File) => {
    if (!selected.name.endsWith('.docx') && !selected.name.endsWith('.doc')) {
      setError('Please upload a valid Word document (.doc or .docx)');
      setFile(null);
      return;
    }
    setFile(selected);
    setError(null);
    setSuccess(false);
  };

  useFilePaste((files) => {
    const file = files[0];
    if (file) validateAndSetFile(file);
  });

  const formatFileSize = (bytes: number) => {
    if (bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      validateAndSetFile(e.target.files[0]);
    }
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const convertToPdf = async () => {
    if (!file) return;
    setIsConverting(true);
    setError(null);
    setSuccess(false);

    try {
      const [{ default: html2pdf }, mammoth] = await Promise.all([
        import('html2pdf.js'),
        import('mammoth'),
      ]);
      const arrayBuffer = await file.arrayBuffer();

      // Convert Word to HTML
      const result = await mammoth.convertToHtml({ arrayBuffer });
      const html = result.value;

      // Create a hidden container for PDF generation
      const renderContainer = document.createElement('div');
      renderContainer.innerHTML = html;

      // Basic styling for the PDF
      renderContainer.style.padding = '40px';
      renderContainer.style.fontFamily = 'Arial, sans-serif';
      renderContainer.style.fontSize = '12pt';
      renderContainer.style.color = '#000000';
      renderContainer.style.backgroundColor = '#ffffff';
      renderContainer.style.width = '800px';

      const opt = {
        margin:       10,
        filename:     file.name.replace(/\.[^/.]+$/, "") + '.pdf',
        image:        { type: 'jpeg' as const, quality: 0.98 },
        html2canvas: {
          scale: 2,
          // html2pdf.js always moves the source element into this page's own
          // document.body to render it (see html2pdf.js/src/worker.js
          // toContainer), so it inherits this app's global stylesheet. That
          // stylesheet defines colors with the oklch() color function, which
          // html2canvas can't parse — it throws on ANY element carrying one,
          // not just ours. onclone runs on html2canvas's own DOM clone right
          // before it renders, so strip every stylesheet from the clone
          // entirely (leaving only inline styles, which we fully control
          // below) rather than trying to override individual color properties.
          onclone: (clonedDoc: Document) => {
            clonedDoc.querySelectorAll('style, link[rel="stylesheet"]').forEach((el) => el.remove());
            const style = clonedDoc.createElement('style');
            style.textContent = `
              * { box-shadow: none !important; background-image: none !important; }
              body { background: #ffffff; }
              a { color: #1a56db; }
            `;
            clonedDoc.head.appendChild(style);
          },
        },
        jsPDF:        { unit: 'mm', format: 'a4', orientation: 'portrait' as const }
      };

      // Generate PDF
      await html2pdf().set(opt).from(renderContainer).save();
      setSuccess(true);
    } catch (err) {
      console.error('Conversion error:', err);
      setError('An error occurred during conversion. Please try a simpler document.');
    } finally {
      setIsConverting(false);
    }
  };

  const [dragging, setDragging] = useState(false);
  const [previewHtml, setPreviewHtml] = useState<string | null>(null);
  const [previewing, setPreviewing] = useState(false);

  // Show the document on a paper-sized page as soon as a file is added
  useEffect(() => {
    if (!file) return;
    let cancelled = false;
    (async () => {
      setPreviewing(true);
      try {
        const mammoth = await import('mammoth');
        const result = await mammoth.convertToHtml({ arrayBuffer: await file.arrayBuffer() });
        if (!cancelled) setPreviewHtml(result.value);
      } catch {
        if (!cancelled) setPreviewHtml(null);
      } finally {
        if (!cancelled) setPreviewing(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [file]);

  // The preview is laid out at the PDF's real width (800px) and scaled down to fit its panel
  const pageRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.4);
  useEffect(() => {
    const el = pageRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setScale(entry.contentRect.width / 800));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const removeFile = () => {
    setFile(null);
    setPreviewHtml(null);
    setSuccess(false);
    setError(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const dropped = e.dataTransfer.files?.[0];
    if (dropped) validateAndSetFile(dropped);
  };

  const stepAdd = (
    <StepPanel step={1} title="Add your Word file">
      <input
        type="file"
        accept=".doc,.docx,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        className="hidden"
        ref={fileInputRef}
        onChange={handleFileChange}
      />
      <div
        role="button"
        tabIndex={0}
        aria-label={file ? `Selected file ${file.name}. Choose another file` : 'Choose a Word file'}
        onClick={() => fileInputRef.current?.click()}
        onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && fileInputRef.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        className={cn(
          'flex-1 flex flex-col items-center justify-center rounded-[14px] border px-6 py-12 md:py-16 text-center cursor-pointer transition-colors',
          dragging
            ? 'border-dashed border-ft-purple bg-brand-50 dark:bg-brand-950/30'
            : file
              ? 'border-gray-200 dark:border-white/10 bg-white dark:bg-white/5 hover:border-gray-900 dark:hover:border-white'
              : 'border-dashed border-gray-300 dark:border-white/15 bg-ft-mist dark:bg-white/5 hover:border-gray-900 dark:hover:border-white',
        )}
      >
        {file && !dragging ? (
          <>
            <span className="mx-auto mb-5 w-20 h-20 rounded-[20px] bg-[#232323] grid place-items-center text-ft-violet">
              <FileText className="w-9 h-9" />
            </span>
            <p className="max-w-full truncate text-base md:text-lg font-medium tracking-[-0.02em] text-gray-900 dark:text-white">
              {file.name}
            </p>
            <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">{formatFileSize(file.size)}</p>
            <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
              <span className="rounded-full border border-gray-300 dark:border-white/20 px-4 py-2 text-sm font-medium text-gray-900 dark:text-white">
                Choose another file
              </span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  removeFile();
                }}
                className="rounded-full px-4 py-2 text-sm text-gray-500 hover:text-red-600 transition-colors"
              >
                Remove
              </button>
            </div>
          </>
        ) : (
          <>
            <span className="mx-auto mb-4 w-12 h-12 rounded-full bg-white dark:bg-white/10 grid place-items-center">
              <Upload className="w-5 h-5 text-gray-700 dark:text-gray-300" />
            </span>
            <p className="text-base md:text-lg font-medium tracking-[-0.02em] text-gray-900 dark:text-white">
              {dragging ? 'Drop it here' : 'Choose a file, drop it here or paste it'}
            </p>
            <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">.docx or .doc</p>
          </>
        )}
      </div>

      {error && <p className="mt-4 rounded-xl bg-red-50 dark:bg-red-900/20 px-4 py-3 text-sm text-red-600 dark:text-red-400">{error}</p>}
    </StepPanel>
  );

  const stepResult = (
    <StepPanel icon={FileDown} title="Your PDF">
      {/* paper preview */}
      <div className="rounded-[14px] bg-ft-mist dark:bg-white/5 p-4 md:p-6">
        <div ref={pageRef} className="relative mx-auto w-full max-w-[340px] aspect-[1/1.414] rounded-md bg-white shadow-[0_12px_30px_-12px_rgba(20,20,20,0.25)] overflow-hidden">
          {previewHtml ? (
            <div
              className="w2p-page absolute left-0 top-0 origin-top-left text-black"
              style={{ width: 800, transform: `scale(${scale})`, padding: 40, fontFamily: 'Arial, sans-serif', fontSize: '12pt' }}
              dangerouslySetInnerHTML={{ __html: previewHtml }}
            />
          ) : (
            <div className="absolute inset-0 p-[9%] flex flex-col gap-[3%]" aria-hidden="true">
              <span className="h-[3%] w-1/2 rounded-full bg-gray-200" />
              {[90, 80, 86, 60, 84, 72].map((w) => (
                <span key={w} className="h-[1.6%] rounded-full bg-gray-100" style={{ width: `${w}%` }} />
              ))}
              <span className="mt-auto text-center text-xs text-gray-400">
                {previewing ? 'Reading your file…' : 'Your PDF will appear here'}
              </span>
            </div>
          )}
        </div>
      </div>

      <button
        type="button"
        onClick={convertToPdf}
        disabled={!file || isConverting}
        className="mt-5 w-full inline-flex items-center justify-center gap-2 rounded-full bg-ft-purple text-white px-6 py-3.5 text-base font-medium hover:bg-brand-700 transition-colors disabled:opacity-40 disabled:pointer-events-none"
      >
        {isConverting ? (
          <>
            <Loader2 className="w-4 h-4 animate-spin" /> Converting…
          </>
        ) : success ? (
          <>
            <FileDown className="w-4 h-4" /> Download again
          </>
        ) : (
          <>
            <FileDown className="w-4 h-4" /> Convert to PDF
          </>
        )}
      </button>

      {success ? (
        <p className="mt-3 inline-flex w-full items-center justify-center gap-1.5 text-sm text-gray-700 dark:text-gray-300">
          <CheckCircle2 className="w-4 h-4 text-emerald-500" /> Done. Your PDF is downloaded.
        </p>
      ) : (
        <p className="mt-3 text-center text-xs text-gray-500 dark:text-gray-400">
          Made in your browser, your file never leaves it. Very complex layouts may look a little different.
        </p>
      )}
    </StepPanel>
  );

  return (
    <div className="w-full animate-in fade-in duration-500">
      <SEOHelmet
        title="Word to PDF Converter Online Free | .doc to PDF Instantly"
        description="Convert Microsoft Word (.doc or .docx) files to PDF securely in your browser without uploading to any server."
      />
      <Workspace steps={[stepAdd]} result={stepResult} />
    </div>
  );
}
