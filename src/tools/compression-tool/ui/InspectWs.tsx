'use client';
/* Binary inspector and checksums. */
import { useEffect, useMemo, useState } from 'react';
import { Play } from 'lucide-react';
import { PanelSection, toolbarPrimary } from '@/components/tools/Editor';
import { Note, Toggle } from '@/components/tools/PanelControls';
import { cn } from '@/lib/utils';
import { ALGORITHMS, algoInfo, type AlgoId } from '@/lib/pack/codecs';
import { detectSignature } from '@/lib/pack/detect';
import { HASHES, matchDigest, sameBytes, type HashId } from '@/lib/pack/hash';
import { entropyNote, findBytes, gzipCrcCheck, parseNeedle, type ByteStats, type HeaderField } from '@/lib/pack/inspect';
import { Shell, useStudio } from './shell';
import { Card, Empty, ErrorBox, HexView, Histogram, InputArea, InputButtons, Num, Pill, Select, Stat, StopButton, Surface, fmtBytes, fmtMs, inputClass, sourceBytes, sourceEmpty, useJob, useKept } from './kit';

export const InspectWs = () => {
  const s = useStudio();
  const bytes = useMemo(() => sourceBytes(s.src), [s.src]);
  const [info, setInfo] = useState<{ stats: ByteStats; header: { format: string; fields: HeaderField[] } | null } | null>(null);
  const [goto, setGoto] = useState<number | undefined>(undefined);
  const [gotoText, setGotoText] = useState('');
  const [needle, setNeedle] = useState('');
  const [unpacked, setUnpacked] = useState<{ algo: AlgoId; bytes: Uint8Array; ms: number; crc?: { stored: number; actual: number; ok: boolean } } | null>(null);
  const job = useJob();
  const sigs = useMemo(() => detectSignature(bytes.subarray(0, 1 << 16), s.src.kind === 'file' ? s.src.name : ''), [bytes, s.src]);

  useEffect(() => {
    setUnpacked(null);
    if (!bytes.length) return setInfo(null);
    let live = true;
    job.run('inspect', [bytes]).then((r) => live && r && setInfo(r));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bytes]);

  const matches = useMemo(() => {
    const n = needle ? parseNeedle(needle) : null;
    return n ? findBytes(bytes, n, 500).map((at) => ({ at, len: n.length })) : [];
  }, [needle, bytes]);
  const algo = sigs.find((x) => x.algo && !x.unsupported && x.confidence !== 'low')?.algo;

  const unpack = async () => {
    if (!algo) return;
    const r = await job.run('decompress', [algo, bytes, {}]);
    if (r) setUnpacked({ algo, bytes: r.out, ms: r.ms, crc: algo === 'gzip' ? gzipCrcCheck(bytes, r.out) : undefined });
  };

  const panel = (
    <>
      <PanelSection title="Go to offset">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const t = gotoText.trim();
            const v = /^0x/i.test(t) ? parseInt(t, 16) : Number(t);
            if (Number.isFinite(v) && v >= 0) setGoto(Math.min(v, Math.max(0, bytes.length - 1)));
          }}
        >
          <input aria-label="Offset" value={gotoText} onChange={(e) => setGotoText(e.target.value)} placeholder="e.g. 0x1f0 or 512" className={inputClass} />
        </form>
      </PanelSection>
      <PanelSection title="Search">
        <input aria-label="Search bytes" value={needle} onChange={(e) => setNeedle(e.target.value)} placeholder='Hex (1f 8b) or "text"' className={inputClass} />
        {needle && (
          <p className="mt-1.5 text-[12.5px] text-gray-500">
            {parseNeedle(needle) ? `${matches.length}${matches.length === 500 ? '+' : ''} matches` : 'Use hex pairs, or text in quotes.'}
          </p>
        )}
        {matches.length > 0 && (
          <div className="mt-2 flex max-h-40 flex-wrap gap-1 overflow-auto">
            {matches.slice(0, 100).map((m) => (
              <button key={m.at} type="button" onClick={() => setGoto(m.at)} className="rounded bg-ft-mist px-1.5 py-0.5 font-mono text-[11.5px] hover:bg-ft-lilac dark:bg-white/10">
                0x{m.at.toString(16)}
              </button>
            ))}
          </div>
        )}
      </PanelSection>
      <PanelSection>
        <Note>Entropy measures how evenly byte values are spread. High entropy suggests compressed, encrypted or random data, but entropy alone cannot tell which.</Note>
      </PanelSection>
    </>
  );

  const canvas = (
    <Surface onFiles={async (fs) => s.setSrc({ kind: 'file', name: fs[0].name, bytes: new Uint8Array(await fs[0].arrayBuffer()) })}>
      {sourceEmpty(s.src) ? (
        <>
          <Card>
            <InputArea src={s.src} setSrc={s.setSrc} label="Data to inspect" className="h-32" id="in-in" />
          </Card>
          <Empty>Drop a file (or paste text) to see its bytes.</Empty>
        </>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            <Stat label="Size" value={fmtBytes(bytes.length)} hint={`${bytes.length} bytes`} />
            <Stat label="Entropy" value={info ? `${info.stats.entropy.toFixed(3)} bits/byte` : '…'} />
            <Stat label="Distinct bytes" value={info ? info.stats.distinct : '…'} />
            <Stat label="Printable" value={info ? `${(info.stats.printable * 100).toFixed(1)}%` : '…'} />
            <Stat label="Zero bytes" value={info ? info.stats.zeros.toLocaleString('en-US') : '…'} />
          </div>
          {info && <p className="text-[13px] text-gray-600 dark:text-gray-300">{entropyNote(info.stats.entropy)}</p>}
          <div className="grid gap-5 lg:grid-cols-2">
            <Card title="Signature">
              {sigs.length ? (
                <ul className="space-y-2">
                  {sigs.slice(0, 4).map((d, i) => (
                    <li key={i}>
                      <span className="text-[14px] font-medium">{d.label}</span> <Pill tone={d.confidence === 'high' ? 'green' : d.confidence === 'medium' ? 'amber' : 'gray'}>{d.confidence}</Pill>
                      <p className="text-[12px] text-gray-500">{d.evidence.join(' · ')}</p>
                      {d.unsupported && <p className="text-[12px] text-amber-700 dark:text-amber-300">{d.unsupported}</p>}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-[13px] text-gray-500">No known signature in the first bytes.</p>
              )}
              {algo && (
                <button type="button" className="mt-3 text-[13.5px] font-medium text-ft-purple" onClick={unpack}>
                  Decompress and compare
                </button>
              )}
              {unpacked && (
                <div className="mt-3 grid grid-cols-3 gap-2">
                  <Stat label="Compressed" value={fmtBytes(bytes.length)} />
                  <Stat label="Decompressed" value={fmtBytes(unpacked.bytes.length)} />
                  <Stat label="Ratio" value={`${(unpacked.bytes.length / Math.max(1, bytes.length)).toFixed(2)}×`} />
                </div>
              )}
              {unpacked?.crc && (
                <p className={cn('mt-2 text-[13px]', unpacked.crc.ok ? 'text-emerald-700 dark:text-emerald-300' : 'text-red-600')}>
                  gzip CRC-32 {unpacked.crc.ok ? 'matches' : 'does NOT match'}: stored {unpacked.crc.stored.toString(16).padStart(8, '0')}, computed {unpacked.crc.actual.toString(16).padStart(8, '0')}.
                </p>
              )}
            </Card>
            <Card title={info?.header ? `${info.header.format} header` : 'Header'}>
              {info?.header?.fields.length ? (
                <table className="w-full text-[13px]">
                  <tbody>
                    {info.header.fields.map((f, i) => (
                      <tr key={i} className="border-b border-gray-100 dark:border-white/5">
                        <th scope="row" className="py-1 pr-3 text-left font-medium text-gray-600 dark:text-gray-300">
                          {f.at ? (
                            <button type="button" className="hover:text-ft-purple" onClick={() => setGoto(f.at![0])}>
                              {f.name}
                            </button>
                          ) : (
                            f.name
                          )}
                        </th>
                        <td className="py-1 break-all">{f.value}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <p className="text-[13px] text-gray-500">No header fields to show for this data.</p>
              )}
            </Card>
          </div>
          {info && (
            <Card title="Byte histogram">
              <Histogram counts={info.stats.histogram} />
              <p className="mt-1 text-[12px] text-gray-500">0x00 to 0xFF, left to right. Purple: printable ASCII.</p>
            </Card>
          )}
          <Card title="Bytes">
            <HexView bytes={bytes} goto={goto} marks={matches} />
          </Card>
        </>
      )}
    </Surface>
  );

  return <Shell panel={panel} canvas={canvas} toolbar={<><InputButtons src={s.src} setSrc={s.setSrc} onNote={s.note} /><StopButton busy={job.busy} onStop={job.stop} /></>} footer={`${fmtBytes(bytes.length)} · the hex view renders only the visible rows`} />;
};

/* ---------------- Checksums ---------------- */

type Row = { label: string; size: number; digests: Record<string, string> };

export const ChecksumsWs = () => {
  const s = useStudio();
  const [ids, setIds] = useKept<HashId[]>('ck-ids', ['sha256', 'crc32', 'adler32']);
  const [roundTrip, setRoundTrip] = useKept('ck-rt', true);
  const [algo, setAlgo] = useKept<AlgoId>('ck-algo', 'gzip');
  const [level, setLevel] = useKept('ck-level', 6);
  const [expected, setExpected] = useState('');
  const [rows, setRows] = useState<Row[]>([]);
  const [verify, setVerify] = useState<{ equal: boolean; firstDiff?: number; ms: number } | null>(null);
  const job = useJob();

  const run = async () => {
    const data = sourceBytes(s.src);
    const out: Row[] = [];
    const h = await job.run('hashes', [data, ids]);
    if (!h) return;
    out.push({ label: 'Original', size: data.length, digests: h });
    setVerify(null);
    if (roundTrip) {
      const c = await job.run('compress', [algo, data, { level: algoInfo(algo).level ? level : undefined }]);
      if (!c) return setRows(out);
      const hc = await job.run('hashes', [c.out, ids]);
      const d = await job.run('decompress', [algo, c.out, {}]);
      if (!hc || !d) return setRows(out);
      const hd = await job.run('hashes', [d.out, ids]);
      out.push({ label: `Compressed (${algoInfo(algo).name})`, size: c.out.length, digests: hc }, { label: 'Decompressed', size: d.out.length, digests: hd ?? {} });
      const t = performance.now();
      const v = sameBytes(data, d.out);
      setVerify({ ...v, ms: performance.now() - t });
    }
    setRows(out);
  };

  const match = expected.trim() && rows[0] ? matchDigest(expected, rows[0].digests) : null;

  const panel = (
    <>
      <PanelSection title="Checksums">
        {HASHES.map((h) => (
          <label key={h.id} className="flex items-start gap-2 py-1.5">
            <input type="checkbox" className="mt-0.5 h-4 w-4 accent-[#7c3aed]" checked={ids.includes(h.id)} onChange={(e) => setIds(e.target.checked ? [...ids, h.id] : ids.filter((x) => x !== h.id))} />
            <span>
              <span className="block text-[14px] font-medium text-ft-ink dark:text-white">
                {h.name} {h.legacy && <Pill tone="amber">not for security</Pill>}
              </span>
              <span className="block text-[12px] text-gray-500">{h.note}</span>
            </span>
          </label>
        ))}
      </PanelSection>
      <PanelSection title="Round trip">
        <Toggle label="Compress, decompress and verify" checked={roundTrip} onChange={setRoundTrip} hint="Shows checksums of the original, compressed and decompressed data, and compares the bytes one by one." />
        {roundTrip && (
          <>
            <Select id="ck-algo" label="Algorithm" value={algo} onChange={setAlgo} options={ALGORITHMS.map((a) => ({ value: a.id, label: a.name }))} />
            {algoInfo(algo).level && <Num id="ck-level" label="Level" value={Math.min(level, algoInfo(algo).level!.max)} min={algoInfo(algo).level!.min} max={algoInfo(algo).level!.max} onChange={setLevel} />}
          </>
        )}
      </PanelSection>
      <PanelSection title="Expected value">
        <input aria-label="Expected checksum" value={expected} onChange={(e) => setExpected(e.target.value)} placeholder="Paste a hex or Base64 checksum" className={inputClass} />
        {match && <p className={cn('mt-1.5 text-[13px]', match.match ? 'text-emerald-700 dark:text-emerald-300' : 'text-red-600')}>{match.note}</p>}
      </PanelSection>
    </>
  );

  const canvas = (
    <Surface onFiles={async (fs) => s.setSrc({ kind: 'file', name: fs[0].name, bytes: new Uint8Array(await fs[0].arrayBuffer()) })}>
      <Card>
        <InputArea src={s.src} setSrc={s.setSrc} label="Data" className="h-32" id="ck-in" />
      </Card>
      <ErrorBox>{job.error}</ErrorBox>
      {!rows.length ? (
        <Empty>Add data and press Calculate.</Empty>
      ) : (
        <>
          {verify && (
            <p role="status" className={cn('rounded-xl px-4 py-3 text-[14px]', verify.equal ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-200' : 'bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-300')}>
              {verify.equal ? `Byte-for-byte identical after the round trip (${rows[0].size.toLocaleString('en-US')} bytes compared in ${fmtMs(verify.ms)}).` : `The round trip changed the data: first difference at byte ${verify.firstDiff}.`}
            </p>
          )}
          {rows.map((r) => (
            <Card key={r.label} title={`${r.label} · ${fmtBytes(r.size)}`}>
              <table className="w-full text-[13px]">
                <tbody>
                  {Object.entries(r.digests).map(([k, v]) => {
                    const hit = match?.match && match.id === k && r === rows[0];
                    return (
                      <tr key={k} className="border-b border-gray-100 dark:border-white/5">
                        <th scope="row" className="w-28 py-1.5 pr-3 text-left font-medium text-gray-600 dark:text-gray-300">
                          {HASHES.find((h) => h.id === k)?.name}
                        </th>
                        <td className={cn('py-1.5 break-all font-mono text-[12.5px]', hit && 'text-emerald-700 dark:text-emerald-300')}>{v}</td>
                        <td className="w-16 text-right">
                          <button type="button" className="text-[12px] text-ft-purple" onClick={() => navigator.clipboard?.writeText(v)}>
                            Copy
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </Card>
          ))}
        </>
      )}
    </Surface>
  );

  return (
    <Shell
      panel={panel}
      canvas={canvas}
      toolbar={<><InputButtons src={s.src} setSrc={s.setSrc} onNote={s.note} /><StopButton busy={job.busy} onStop={job.stop} /></>}
      actions={
        <button type="button" className={toolbarPrimary} onClick={run} disabled={job.busy || sourceEmpty(s.src) || !ids.length}>
          <Play className="w-4 h-4" /> Calculate
        </button>
      }
      footer="Checksums are calculated on your device. CRC-32 and Adler-32 catch accidents, not tampering."
    />
  );
};
