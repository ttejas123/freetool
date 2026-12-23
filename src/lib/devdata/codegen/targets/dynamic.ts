/* Python (dataclasses), Pydantic v2, Ruby, Crystal, Elm, Haskell and Pike. */
import { fieldName, ident, kw, uniqueNames, type Model, type Naming, type ObjDef, type TypeRef } from '../model';
import type { GenOptions } from '../types';

const naming = (o: GenOptions, dflt: Naming): Naming => (o.naming === 'auto' ? dflt : o.naming);
const names = (ob: ObjDef, o: GenOptions, dflt: Naming, reserved: Set<string>, esc?: (s: string) => string) => uniqueNames(ob.fields.map((f) => ident(fieldName(f.json, naming(o, dflt)), reserved, esc)));
const lit = (s: string) => JSON.stringify(s);
/** Ruby and Crystal read #{ in double quotes as interpolation. */
const rbLit = (s: string) => JSON.stringify(s).replace(/#(?=[{$@])/g, '\\#');

/* ---------------- Python ---------------- */
const PY_KW = kw('False None True and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield match case type');
const pyType = (t: TypeRef): string => {
  switch (t.k) {
    case 'prim':
      return t.p === 'string' ? 'str' : t.p === 'integer' ? 'int' : t.p === 'number' ? (t.big ? 'Decimal' : 'float') : t.p === 'boolean' ? 'bool' : 'Any';
    case 'object':
      return t.name;
    case 'array':
      return `List[${pyType(t.of)}]`;
    case 'union':
      return `Union[${t.of.map(pyType).join(', ')}]`;
  }
};

export const python = (m: Model, o: GenOptions): string => {
  const classes = m.objects.map((ob) => {
    const ns = names(ob, o, 'snake', PY_KW);
    // required fields first (dataclasses need defaults last)
    const order = ob.fields.map((f, i) => ({ f, n: ns[i] })).sort((a, b) => Number(a.f.optional) - Number(b.f.optional));
    const body = order.map(({ f, n }) => `    ${n}: ${f.optional || f.nullable ? `Optional[${pyType(f.type)}]` : pyType(f.type)}${f.optional ? ' = None' : ''}`).join('\n');
    const conv = (t: TypeRef, e: string): string => (t.k === 'object' ? `${t.name}.from_dict(${e})` : t.k === 'array' && t.of.k === 'object' ? `[${t.of.name}.from_dict(x) for x in ${e}]` : e);
    const from = order
      .map(({ f, n }) => {
        const get = `d.get(${lit(f.json)})`;
        const c = conv(f.type, get);
        return `            ${n}=${c !== get && (f.optional || f.nullable) ? `${c} if ${get} is not None else None` : f.optional ? get : c === get ? `d[${lit(f.json)}]` : conv(f.type, `d[${lit(f.json)}]`)},`;
      })
      .join('\n');
    return `@dataclass\nclass ${ob.name}:\n${body || '    pass'}\n\n    @classmethod\n    def from_dict(cls, d: Dict[str, Any]) -> "${ob.name}":\n        return cls(\n${from}\n        )`;
  });
  const usesDec = classes.some((c) => c.includes('Decimal'));
  return `from __future__ import annotations\n\nfrom dataclasses import dataclass\nfrom typing import Any, Dict, List, Optional, Union\n${usesDec ? 'from decimal import Decimal\n' : ''}\n\n${classes.join('\n\n\n')}\n`;
};

export const pydantic = (m: Model, o: GenOptions): string => {
  const classes = m.objects.map((ob) => {
    const ns = names(ob, o, 'snake', PY_KW).map((n) => (n.startsWith('_') ? `field${n}` : n));
    const body = ob.fields
      .map((f, i) => {
        const t = f.optional || f.nullable ? `Optional[${pyType(f.type)}]` : pyType(f.type);
        const args: string[] = [];
        if (f.optional) args.push('default=None');
        if (f.json !== ns[i]) args.push(`alias=${lit(f.json)}`);
        return `    ${ns[i]}: ${t}${args.length ? ` = Field(${args.join(', ')})` : ''}`;
      })
      .join('\n');
    const cfg = ob.fields.some((f, i) => f.json !== ns[i]) ? '\n    model_config = ConfigDict(populate_by_name=True)\n' : '';
    return `class ${ob.name}(BaseModel):${cfg}\n${body || '    pass'}`;
  });
  const root = m.root.k !== 'object' ? `\n\n\n${m.rootName} = RootModel[${pyType(m.root)}]` : '';
  const usesDec = classes.some((c) => c.includes('Decimal'));
  return `from __future__ import annotations\n\nfrom typing import Any, List, Optional, Union\n${usesDec ? 'from decimal import Decimal\n' : ''}\nfrom pydantic import BaseModel, ConfigDict, Field${root ? ', RootModel' : ''}\n\n\n${classes.join('\n\n\n')}${root}\n`;
};

/* ---------------- Ruby ---------------- */
const RB_KW = kw('BEGIN END alias and begin break case class def defined do else elsif end ensure false for if in module next nil not or redo rescue retry return self super then true undef unless until when while yield');
export const ruby = (m: Model, o: GenOptions): string => {
  const classes = m.objects.map((ob) => {
    const ns = names(ob, o, 'snake', RB_KW);
    const conv = (t: TypeRef, e: string): string => (t.k === 'object' ? `${e} && ${t.name}.from_hash(${e})` : t.k === 'array' && t.of.k === 'object' ? `${e}&.map { |x| ${t.of.name}.from_hash(x) }` : e);
    const back = (t: TypeRef, e: string): string => (t.k === 'object' ? `${e}&.to_h` : t.k === 'array' && t.of.k === 'object' ? `${e}&.map(&:to_h)` : e);
    return `class ${ob.name}\n  attr_accessor ${ns.map((n) => `:${n}`).join(', ')}\n\n  def initialize(${ns.map((n) => `${n}: nil`).join(', ')})\n${ns.map((n) => `    @${n} = ${n}`).join('\n')}\n  end\n\n  def self.from_hash(h)\n    new(\n${ob.fields.map((f, i) => `      ${ns[i]}: ${conv(f.type, `h[${rbLit(f.json)}]`)}`).join(',\n')}\n    )\n  end\n\n  def to_h\n    {\n${ob.fields.map((f, i) => `      ${rbLit(f.json)} => ${back(f.type, `@${ns[i]}`)}`).join(',\n')}\n    }\n  end\nend`;
  });
  return `# Plain Ruby; use with JSON.parse(text) and Root.from_hash(hash)\nrequire "json"\n\n${classes.join('\n\n')}\n`;
};

/* ---------------- Crystal ---------------- */
const CR_KW = kw('abstract alias annotation as asm begin break case class def do else elsif end ensure enum extend false for fun if in include instance_sizeof is_a lib macro module next nil of out pointerof private protected require rescue return select self sizeof struct super then true type typeof uninitialized union unless until verbatim when while with yield');
export const crystal = (m: Model, o: GenOptions): string => {
  const ct = (t: TypeRef): string => {
    switch (t.k) {
      case 'prim':
        return t.p === 'string' ? 'String' : t.p === 'integer' ? (t.big ? 'BigInt' : 'Int64') : t.p === 'number' ? 'Float64' : t.p === 'boolean' ? 'Bool' : 'JSON::Any';
      case 'object':
        return t.name;
      case 'array':
        return `Array(${ct(t.of)})`;
      case 'union':
        return 'JSON::Any';
    }
  };
  const classes = m.objects.map((ob) => {
    const ns = names(ob, o, 'snake', CR_KW);
    const props = ob.fields.map((f, i) => `${f.json !== ns[i] ? `  @[JSON::Field(key: ${rbLit(f.json)})]\n` : ''}  getter ${ns[i]} : ${ct(f.type)}${f.optional || f.nullable ? '?' : ''}`).join('\n\n');
    return `class ${ob.name}\n  include JSON::Serializable\n\n${props}\nend`;
  });
  const big = classes.some((c) => c.includes('BigInt'));
  return `require "json"\n${big ? 'require "big"\nrequire "big/json"\n' : ''}\n${classes.join('\n\n')}\n`;
};

/* ---------------- Elm ---------------- */
const ELM_KW = kw('if then else case of let in type module where import exposing as port alias infix');
export const elm = (m: Model, o: GenOptions): string => {
  const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
  const et = (t: TypeRef): string => {
    switch (t.k) {
      case 'prim':
        return t.p === 'string' ? 'String' : t.p === 'integer' ? (t.big ? 'Float' : 'Int') : t.p === 'number' ? 'Float' : t.p === 'boolean' ? 'Bool' : 'Json.Decode.Value';
      case 'object':
        return t.name;
      case 'array':
        return `List ${/\s/.test(et(t.of)) ? `(${et(t.of)})` : et(t.of)}`;
      case 'union':
        return 'Json.Decode.Value';
    }
  };
  const dec = (t: TypeRef): string => {
    switch (t.k) {
      case 'prim':
        return t.p === 'string' ? 'Decode.string' : t.p === 'integer' ? (t.big ? 'Decode.float' : 'Decode.int') : t.p === 'number' ? 'Decode.float' : t.p === 'boolean' ? 'Decode.bool' : 'Decode.value';
      case 'object':
        return `${lower(t.name)}Decoder`;
      case 'array':
        return `(Decode.list ${dec(t.of)})`;
      case 'union':
        return 'Decode.value';
    }
  };
  const parts = m.objects.map((ob) => {
    const ns = names(ob, o, 'camel', ELM_KW, (s) => `${s}_`).map((n) => lower(n.replace(/^_+/, '')) || 'field');
    const ft = (f: (typeof ob.fields)[number]) => (f.optional || f.nullable ? `Maybe ${/\s/.test(et(f.type)) ? `(${et(f.type)})` : et(f.type)}` : et(f.type));
    const alias = `type alias ${ob.name} =\n    { ${ob.fields.map((f, i) => `${ns[i]} : ${ft(f)}`).join('\n    , ')}\n    }`;
    const pipe = ob.fields
      .map((f) => (f.optional || f.nullable ? `        |> optional ${lit(f.json)} (Decode.nullable ${dec(f.type)}) Nothing` : `        |> required ${lit(f.json)} ${dec(f.type)}`))
      .join('\n');
    const d = `${lower(ob.name)}Decoder : Decoder ${ob.name}\n${lower(ob.name)}Decoder =\n    Decode.succeed ${ob.name}\n${pipe}`;
    return `${ob.fields.length ? alias : `type alias ${ob.name} =\n    {}`}\n\n\n${d}`;
  });
  return `module ${o.pkg || o.rootName} exposing (..)\n\n-- Needs NoRedInk/elm-json-decode-pipeline\n\nimport Json.Decode as Decode exposing (Decoder)\nimport Json.Decode.Pipeline exposing (optional, required)\n\n\n${parts.join('\n\n\n')}\n`.replace(/Json\.Decode\.Value/g, 'Decode.Value');
};

/* ---------------- Haskell (Aeson) ---------------- */
const HS_KW = kw('case class data default deriving do else foreign if import in infix infixl infixr instance let module newtype of then type where forall mdo family role pattern proc rec');
export const haskell = (m: Model, o: GenOptions): string => {
  const ht = (t: TypeRef): string => {
    switch (t.k) {
      case 'prim':
        return t.p === 'string' ? 'Text' : t.p === 'integer' ? 'Integer' : t.p === 'number' ? 'Scientific' : t.p === 'boolean' ? 'Bool' : 'Value';
      case 'object':
        return t.name;
      case 'array':
        return `[${ht(t.of)}]`;
      case 'union':
        return 'Value';
    }
  };
  const parts = m.objects.map((ob) => {
    const pre = ob.name.charAt(0).toLowerCase() + ob.name.slice(1);
    const ns = uniqueNames(ob.fields.map((f) => ident(`${pre}${fieldName(f.json, 'pascal').replace(/^[^A-Za-z]+/, '') || 'Field'}`, HS_KW)));
    const ft = (f: (typeof ob.fields)[number]) => (f.optional || f.nullable ? `Maybe ${/\s|\[/.test(ht(f.type)) ? `(${ht(f.type)})` : ht(f.type)}` : ht(f.type));
    const rec = ob.fields.length ? `data ${ob.name} = ${ob.name}\n  { ${ob.fields.map((f, i) => `${ns[i]} :: ${ft(f)}`).join('\n  , ')}\n  } deriving (Show, Eq)` : `data ${ob.name} = ${ob.name} deriving (Show, Eq)`;
    const parse = ob.fields.length
      ? `instance FromJSON ${ob.name} where\n  parseJSON = withObject ${lit(ob.name)} $ \\o ->\n    ${ob.name}\n      <$> ${ob.fields.map((f) => `o ${f.optional || f.nullable ? '.:?' : '.:'} ${lit(f.json)}`).join('\n      <*> ')}`
      : `instance FromJSON ${ob.name} where\n  parseJSON = withObject ${lit(ob.name)} $ \\_ -> pure ${ob.name}`;
    const tojson = `instance ToJSON ${ob.name} where\n  toJSON x = object\n    [ ${ob.fields.map((f, i) => `${lit(f.json)} .= ${ns[i]} x`).join('\n    , ') || ''}\n    ]`;
    return `${rec}\n\n${parse}\n\n${ob.fields.length ? tojson : `instance ToJSON ${ob.name} where\n  toJSON _ = object []`}`;
  });
  return `{-# LANGUAGE OverloadedStrings #-}\nmodule ${o.pkg || o.rootName} where\n\nimport Data.Aeson\nimport Data.Scientific (Scientific)\nimport Data.Text (Text)\n\n${parts.join('\n\n')}\n`;
};

/* ---------------- Pike ---------------- */
const PIKE_KW = kw('array break case catch class constant continue default do else enum extern final float for foreach function gauge if import inherit inline int lambda local mapping mixed multiset nomask object optional private program protected public return sscanf static string switch typedef typeof void while');
export const pike = (m: Model, o: GenOptions): string => {
  const pt = (t: TypeRef): string => {
    switch (t.k) {
      case 'prim':
        return t.p === 'string' ? 'string' : t.p === 'integer' ? 'int' : t.p === 'number' ? 'float' : t.p === 'boolean' ? 'int(0..1)' : 'mixed';
      case 'object':
        return t.name;
      case 'array':
        return `array(${pt(t.of)})`;
      case 'union':
        return 'mixed';
    }
  };
  const classes = m.objects.map((ob) => {
    const ns = names(ob, o, 'snake', PIKE_KW);
    const fields = ob.fields.map((f, i) => `  ${pt(f.type)}${f.optional || f.nullable ? '|zero' : ''} ${ns[i]};`).join('\n');
    const conv = (t: TypeRef, e: string): string => (t.k === 'object' ? `${e} && ${t.name}(${e})` : t.k === 'array' && t.of.k === 'object' ? `${e} && map(${e}, lambda(mapping x) { return ${t.of.name}(x); })` : t.k === 'prim' && t.p === 'boolean' ? `${e} == Val.true` : e);
    const create = `  protected void create(mapping(string:mixed) m) {\n${ob.fields.map((f, i) => `    ${ns[i]} = ${conv(f.type, `m[${lit(f.json)}]`)};`).join('\n')}\n  }`;
    return `class ${ob.name} {\n${fields}\n\n${create}\n}`;
  });
  return `// Use with Standards.JSON.decode(text), then ${m.root.k === 'object' ? `${m.root.name}(data)` : 'map the items'}\n\n${classes.join('\n\n')}\n`;
};
