'use client';

import { useState } from 'react';
import { Activity, Flame, Settings2, User } from 'lucide-react';
import { SEOHelmet } from '../../components/SEOHelmet';
import { Editor, PanelSection, ToolbarSegment } from '@/components/tools/Editor';
import { OptionButton, Switch, fieldClass } from '@/components/tools/Studio';
import { ChoiceTile, CopyAction, Page, StatTile, ToggleRow, usePageAspect } from '@/components/tools/TextKit';
import { cn } from '@/lib/utils';

/*
 * BMI in the Canva-style editor:
 *   panels About you / Calories / Settings on the left,
 *   a page in the middle (height and weight, the BMI on a coloured scale, the healthy weight range),
 *   metric / imperial in the top bar, Copy on the right.
 * Everything is worked out on the device. It is a guide, not medical advice.
 */

type Units = 'metric' | 'imperial';
type Sex = 'female' | 'male' | '';
type Formula = 'standard' | 'new';

const ACTIVITY = [
  { id: 1.2, title: 'Sitting most of the day', hint: 'Little or no exercise' },
  { id: 1.375, title: 'Lightly active', hint: 'Exercise 1–3 days a week' },
  { id: 1.55, title: 'Active', hint: 'Exercise 3–5 days a week' },
  { id: 1.725, title: 'Very active', hint: 'Hard exercise 6–7 days' },
  { id: 1.9, title: 'Athlete', hint: 'Training twice a day' },
];

const LB = 0.45359237;
const IN = 2.54;

const bands = (asian: boolean) =>
  asian
    ? [
        { max: 18.5, label: 'Underweight', color: '#bfe3ff', ink: '#0d3b5e' },
        { max: 23, label: 'Healthy', color: '#d4fbb6', ink: '#2f5d12' },
        { max: 27.5, label: 'Overweight', color: '#fff3c4', ink: '#7a5b00' },
        { max: Infinity, label: 'Obese', color: '#ffc8e8', ink: '#9d174d' },
      ]
    : [
        { max: 18.5, label: 'Underweight', color: '#bfe3ff', ink: '#0d3b5e' },
        { max: 25, label: 'Healthy', color: '#d4fbb6', ink: '#2f5d12' },
        { max: 30, label: 'Overweight', color: '#fff3c4', ink: '#7a5b00' },
        { max: Infinity, label: 'Obese', color: '#ffc8e8', ink: '#9d174d' },
      ];

const SCALE_MIN = 14;
const SCALE_MAX = 40;

export default function BmiCalculator() {
  const [units, setUnits] = useState<Units>('metric');
  const [cm, setCm] = useState('170');
  const [kg, setKg] = useState('68');
  const [ft, setFt] = useState('5');
  const [inch, setInch] = useState('7');
  const [lb, setLb] = useState('150');
  const [age, setAge] = useState('30');
  const [sex, setSex] = useState<Sex>('');
  const [waist, setWaist] = useState('');
  const [activity, setActivity] = useState(1.375);
  const [formula, setFormula] = useState<Formula>('standard');
  const [asian, setAsian] = useState(false);
  const aspect = usePageAspect(1.45, 0.5);

  const heightCm = units === 'metric' ? parseFloat(cm) : ((parseFloat(ft) || 0) * 12 + (parseFloat(inch) || 0)) * IN;
  const weightKg = units === 'metric' ? parseFloat(kg) : parseFloat(lb) * LB;
  const m = heightCm / 100;
  const ok = heightCm > 50 && heightCm < 260 && weightKg > 10 && weightKg < 400;
  const bmi = ok ? (formula === 'standard' ? weightKg / (m * m) : (1.3 * weightKg) / Math.pow(m, 2.5)) : 0;
  const list = bands(asian);
  const band = list.find((b) => bmi < b.max) ?? list[list.length - 1];
  const low = 18.5;
  const high = asian ? 23 : 24.9;
  const wFor = (b: number) => (formula === 'standard' ? b * m * m : (b * Math.pow(m, 2.5)) / 1.3);
  const minW = ok ? wFor(low) : 0;
  const maxW = ok ? wFor(high) : 0;

  const showW = (k: number) => (units === 'metric' ? `${k.toFixed(1)} kg` : `${(k / LB).toFixed(1)} lb`);
  const away = !ok ? '' : weightKg < minW ? `${showW(minW - weightKg)} below the healthy range` : weightKg > maxW ? `${showW(weightKg - maxW)} above the healthy range` : 'Inside the healthy range';

  // BMR: Mifflin–St Jeor; needs age and sex
  const years = parseFloat(age);
  const bmr = ok && years > 0 && sex ? 10 * weightKg + 6.25 * heightCm - 5 * years + (sex === 'male' ? 5 : -161) : 0;
  const tdee = bmr * activity;
  // body fat estimate from BMI (Deurenberg), adults only
  const fat = ok && years >= 18 && sex ? 1.2 * bmi + 0.23 * years - 10.8 * (sex === 'male' ? 1 : 0) - 5.4 : 0;
  const waistCm = waist ? (units === 'metric' ? parseFloat(waist) : parseFloat(waist) * IN) : 0;
  const whtr = ok && waistCm > 0 ? waistCm / heightCm : 0;

  const pos = ok ? Math.min(100, Math.max(0, ((bmi - SCALE_MIN) / (SCALE_MAX - SCALE_MIN)) * 100)) : 0;
  const summary = ok ? `BMI ${bmi.toFixed(1)} (${band.label}). Healthy weight for my height: ${showW(minW)} – ${showW(maxW)}.` : '';

  /* ---------- panels ---------- */

  const youPanel = (
    <>
      <PanelSection title="Age">
        <input inputMode="numeric" value={age} onChange={(e) => setAge(e.target.value)} aria-label="Age" className={fieldClass} placeholder="Years" />
      </PanelSection>
      <PanelSection title="Sex" hint="Used for calories and body fat">
        <div className="grid grid-cols-2 gap-2">
          <OptionButton selected={sex === 'female'} onClick={() => setSex(sex === 'female' ? '' : 'female')}>
            Female
          </OptionButton>
          <OptionButton selected={sex === 'male'} onClick={() => setSex(sex === 'male' ? '' : 'male')}>
            Male
          </OptionButton>
        </div>
      </PanelSection>
      <PanelSection title={`Waist (${units === 'metric' ? 'cm' : 'in'})`} hint="Optional. Measure at your belly button.">
        <input inputMode="decimal" value={waist} onChange={(e) => setWaist(e.target.value)} aria-label="Waist" className={fieldClass} placeholder={units === 'metric' ? 'e.g. 80' : 'e.g. 32'} />
        {whtr > 0 && (
          <p className={cn('mt-3 rounded-xl px-4 py-3 text-sm font-medium', whtr < 0.5 ? 'bg-ft-lime text-[#2f5d12]' : 'bg-ft-yellow text-[#7a5b00]')}>
            Waist to height: {whtr.toFixed(2)}. {whtr < 0.5 ? 'Under 0.5 is a healthy sign.' : 'Keeping it under 0.5 lowers health risk.'}
          </p>
        )}
      </PanelSection>
    </>
  );

  const caloriesPanel = (
    <>
      <PanelSection title="How active are you?">
        <div className="grid gap-2">
          {ACTIVITY.map((a) => (
            <ChoiceTile key={a.id} selected={activity === a.id} onClick={() => setActivity(a.id)} title={a.title} hint={a.hint} />
          ))}
        </div>
      </PanelSection>
      <PanelSection title="Calories a day">
        {bmr ? (
          <div className="grid grid-cols-2 gap-2">
            <StatTile label="To stay the same" value={Math.round(tdee).toLocaleString()} />
            <StatTile label="At rest (BMR)" value={Math.round(bmr).toLocaleString()} />
            <StatTile label="To lose ~0.5 kg a week" value={Math.round(tdee - 500).toLocaleString()} />
            <StatTile label="To gain ~0.5 kg a week" value={Math.round(tdee + 500).toLocaleString()} />
          </div>
        ) : (
          <p className="text-sm text-gray-500 dark:text-gray-400">Add your age and sex in About you.</p>
        )}
      </PanelSection>
    </>
  );

  const settingsPanel = (
    <>
      <PanelSection title="Formula">
        <div className="grid gap-2">
          <ChoiceTile selected={formula === 'standard'} onClick={() => setFormula('standard')} title="Standard BMI" hint="Weight ÷ height²" />
          <ChoiceTile selected={formula === 'new'} onClick={() => setFormula('new')} title="New BMI" hint="Fairer for very tall or short people" />
        </div>
      </PanelSection>
      <PanelSection>
        <ToggleRow title="Asian limits" hint="Healthy up to 23, as WHO suggests for Asian adults">
          <Switch checked={asian} onChange={() => setAsian(!asian)} label="Asian limits" />
        </ToggleRow>
      </PanelSection>
      <p className="text-sm text-gray-500 dark:text-gray-400 pt-2">BMI does not see muscle, age or where weight sits. Use it as a guide and talk to a doctor about your health.</p>
    </>
  );

  /* ---------- page ---------- */

  const field = (id: string, label: string, value: string, set: (v: string) => void, unit: string) => (
    <label htmlFor={id} className="min-w-0 flex-1">
      <span className="block mb-1.5 text-xs font-medium uppercase tracking-[0.14em] text-gray-400">{label}</span>
      <span className="flex items-baseline gap-1.5 border-b-[1.5px] border-gray-200 dark:border-white/15 focus-within:border-ft-purple pb-1 transition-colors">
        <input id={id} inputMode="decimal" value={value} onChange={(e) => set(e.target.value)} onFocus={(e) => e.target.select()} className="min-w-0 w-full bg-transparent text-3xl sm:text-4xl font-semibold tabular-nums tracking-[-0.04em] text-ft-ink dark:text-white focus:outline-none" />
        <span className="text-sm text-gray-500">{unit}</span>
      </span>
    </label>
  );

  const page = (
    <Page>
      <div className="px-5 sm:px-8 pt-5 sm:pt-7 pb-5 flex gap-4 sm:gap-8">
        {units === 'metric' ? (
          <>
            {field('bmi-cm', 'Height', cm, setCm, 'cm')}
            {field('bmi-kg', 'Weight', kg, setKg, 'kg')}
          </>
        ) : (
          <>
            <div className="flex gap-3 min-w-0 flex-1">
              {field('bmi-ft', 'Height', ft, setFt, 'ft')}
              {field('bmi-in', '\u00a0', inch, setInch, 'in')}
            </div>
            {field('bmi-lb', 'Weight', lb, setLb, 'lb')}
          </>
        )}
      </div>
      <div className="flex-1 min-h-0 overflow-auto flex flex-col border-t border-dashed border-gray-200 dark:border-white/10 bg-ft-mist/50 dark:bg-white/[0.02] px-5 sm:px-8 py-5">
        <div className="my-auto flex flex-col gap-4 sm:gap-5">
        <div className="flex items-end justify-between gap-4">
          <div>
            <span className="block text-xs font-medium uppercase tracking-[0.14em] text-ft-purple dark:text-ft-violet">Your BMI</span>
            <span className="block text-5xl sm:text-7xl font-semibold tabular-nums tracking-[-0.05em] text-ft-ink dark:text-white" aria-live="polite">
              {ok ? bmi.toFixed(1) : '—'}
            </span>
          </div>
          {ok && (
            <span className="mb-2 rounded-full px-4 py-1.5 text-sm font-semibold" style={{ background: band.color, color: band.ink }}>
              {band.label}
            </span>
          )}
        </div>

        {/* scale */}
        <div>
          <div className="relative flex h-3 rounded-full overflow-hidden">
            {list.map((b, i) => {
              const from = i === 0 ? SCALE_MIN : list[i - 1].max;
              const to = Math.min(b.max, SCALE_MAX);
              return <span key={b.label} style={{ background: b.color, width: `${((to - from) / (SCALE_MAX - SCALE_MIN)) * 100}%` }} />;
            })}
          </div>
          <div className="relative h-0">
            {ok && <span className="absolute -top-[18px] -translate-x-1/2 w-4 h-4 rounded-full bg-ft-ink ring-[3px] ring-white dark:ring-[#141414] transition-[left]" style={{ left: `${pos}%` }} />}
          </div>
          <div className="mt-2 flex justify-between text-[11px] text-gray-500 tabular-nums">
            <span>{SCALE_MIN}</span>
            <span>18.5</span>
            <span>{asian ? 23 : 25}</span>
            <span>{asian ? 27.5 : 30}</span>
            <span>{SCALE_MAX}+</span>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <div className="rounded-xl bg-white dark:bg-white/5 px-4 py-3">
            <div className="text-xs text-gray-500">Healthy weight for you</div>
            <div className="text-lg font-semibold tabular-nums text-ft-ink dark:text-white">{ok ? `${showW(minW)} – ${showW(maxW)}` : '—'}</div>
          </div>
          <div className="rounded-xl bg-white dark:bg-white/5 px-4 py-3">
            <div className="text-xs text-gray-500">Where you are</div>
            <div className="text-lg font-semibold text-ft-ink dark:text-white">{away || '—'}</div>
          </div>
          <div className="rounded-xl bg-white dark:bg-white/5 px-4 py-3">
            <div className="text-xs text-gray-500">{fat ? 'Body fat (estimate)' : 'Calories a day'}</div>
            <div className="text-lg font-semibold tabular-nums text-ft-ink dark:text-white">{fat ? `${fat.toFixed(0)}%` : tdee ? Math.round(tdee).toLocaleString() : 'Add age and sex'}</div>
          </div>
        </div>
        </div>
      </div>
    </Page>
  );

  return (
    <div className="w-full">
      <SEOHelmet
        title="BMI Calculator — Healthy Weight, Calories and Body Fat"
        description="Work out your BMI in kg and cm or lb and feet, see your healthy weight range, daily calories for your activity, estimated body fat and waist-to-height ratio."
      />
      <Editor
        tabs={[
          { id: 'you', label: 'About you', icon: User, content: youPanel },
          { id: 'calories', label: 'Calories', icon: Flame, content: caloriesPanel },
          { id: 'settings', label: 'Settings', icon: Settings2, content: settingsPanel },
        ]}
        aspect={aspect}
        toolbar={
          <ToolbarSegment
            label="Units"
            value={units}
            onChange={(u) => {
              // carry the numbers across so nothing is lost
              if (u === 'imperial' && units === 'metric') {
                const totalIn = (parseFloat(cm) || 0) / IN;
                setFt(String(Math.floor(totalIn / 12)));
                setInch(String(Math.round(totalIn % 12)));
                setLb(String(Math.round((parseFloat(kg) || 0) / LB)));
                if (waist) setWaist(String(Math.round(parseFloat(waist) / IN)));
              }
              if (u === 'metric' && units === 'imperial') {
                setCm(String(Math.round(((parseFloat(ft) || 0) * 12 + (parseFloat(inch) || 0)) * IN)));
                setKg(String(Math.round((parseFloat(lb) || 0) * LB)));
                if (waist) setWaist(String(Math.round(parseFloat(waist) * IN)));
              }
              setUnits(u);
            }}
            options={[
              { value: 'metric', label: 'kg · cm' },
              { value: 'imperial', label: 'lb · ft' },
            ]}
          />
        }
        actions={<CopyAction text={summary} />}
        canvas={page}
        footer={
          <span className="inline-flex items-center gap-1.5">
            <Activity className="w-3.5 h-3.5" /> A guide for adults, not medical advice
          </span>
        }
      />
    </div>
  );
}
