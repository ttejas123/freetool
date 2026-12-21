/* Browser-side export: downloads, PNG rasterising and clipboard. */

export const MAX_EXPORT = 8000;
export const clampExport = (v: number) => Math.max(16, Math.min(MAX_EXPORT, Math.round(v) || 16));

export const safeFileName = (name: string) => name.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '') || 'pattern';

const triggerDownload = (href: string, name: string) => {
  const a = document.createElement('a');
  a.href = href;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
};

export const downloadText = (text: string, name: string, type: string) => {
  const url = URL.createObjectURL(new Blob([text], { type }));
  triggerDownload(url, name);
  setTimeout(() => URL.revokeObjectURL(url), 2000);
};

/** Draw an SVG document onto a canvas of exactly w × h and download it as PNG. */
export const downloadPng = (svg: string, w: number, h: number, name: string) =>
  new Promise<void>((resolve, reject) => {
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) return reject(new Error('Canvas is not available'));
      ctx.drawImage(img, 0, 0, w, h);
      canvas.toBlob((blob) => {
        if (!blob) return reject(new Error('The picture is too large for this browser'));
        const png = URL.createObjectURL(blob);
        triggerDownload(png, name);
        setTimeout(() => URL.revokeObjectURL(png), 2000);
        resolve();
      }, 'image/png');
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Could not draw the pattern'));
    };
    img.src = url;
  });

export const copyText = async (text: string) => {
  if (navigator.clipboard?.writeText) return navigator.clipboard.writeText(text);
  // older browsers / insecure origins
  const area = document.createElement('textarea');
  area.value = text;
  area.style.position = 'fixed';
  area.style.opacity = '0';
  document.body.appendChild(area);
  area.select();
  const ok = document.execCommand('copy');
  area.remove();
  if (!ok) throw new Error('Copy is blocked');
};
